import type { AccountIdentity } from './portfolio';

export type Position = {
  kind: 'equity' | 'crypto';
  symbol: string;
  quantity: string;
  marketValue: string | null;
  dayChange?: number | null;
};

export type HoldingsAccount = AccountIdentity & { positions: Position[] | null };

export type Holding = {
  id: string;
  kind: Position['kind'];
  symbol: string;
  quantity: number;
  marketValue: number | null;
  dayChange: number | null;
  accountCount: number;
  weight: number | null;
};

export function groupHoldings(accounts: HoldingsAccount[]) {
  const grouped = new Map<string, Omit<Holding, 'weight'> & { accounts: Set<string> }>();
  for (const account of accounts) {
    for (const position of account.positions ?? []) {
      const id = `${position.kind}:${position.symbol}`;
      const row = grouped.get(id) ?? {
        id, kind: position.kind, symbol: position.symbol, quantity: 0,
        marketValue: 0, dayChange: null, accountCount: 0, accounts: new Set<string>(),
      };
      row.accounts.add(account.id);
      if (!account.stale && typeof position.dayChange === 'number' && Number.isFinite(position.dayChange)) {
        row.dayChange = position.dayChange;
      }
      row.quantity += Number(position.quantity);
      if (row.marketValue === null || position.marketValue === null) row.marketValue = null;
      else row.marketValue += Number(position.marketValue);
      grouped.set(id, row);
    }
  }

  const rows = [...grouped.values()];
  const pricedLongValue = rows.reduce((sum, row) => sum + Math.max(0, row.marketValue ?? 0), 0);
  const holdings: Holding[] = rows.map(({ accounts: owners, ...row }) => ({
    ...row,
    accountCount: owners.size,
    weight: pricedLongValue > 0 && row.marketValue !== null && row.marketValue > 0
      ? row.marketValue / pricedLongValue : null,
  }));
  return { holdings, pricedLongValue };
}

export const formatPercent = new Intl.NumberFormat('en-US', {
  style: 'percent', maximumFractionDigits: 1,
}).format;

export const formatQuantity = new Intl.NumberFormat('en-US', { maximumFractionDigits: 12 }).format;
