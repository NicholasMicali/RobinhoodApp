import { useCallback, useEffect, useRef, useState } from 'react';

export type Balance = {
  currency: string;
  total: string;
  cash: string | null;
  equity: string | null;
  crypto?: string | null;
  buyingPower?: string | null;
  unleveragedBuyingPower?: string | null;
  cryptoBuyingPower?: string | null;
  pendingDeposits?: string | null;
};

export type AccountIdentity = {
  id: string;
  name: string | null;
  type: string | null;
  updatedAt: string | null;
  stale: boolean;
};

export type Account = AccountIdentity & { balance: Balance | null };

type Snapshot<T> = {
  accounts: T[];
  checkedAt: string;
  error: 'setup' | 'authentication' | 'unavailable' | null;
};

export function useAccountSnapshot<T extends AccountIdentity>(endpoint: string, autoRefresh = true) {
  const [snapshot, setSnapshot] = useState<Snapshot<T> | null>(null);
  const [pending, setPending] = useState(true);
  const [networkError, setNetworkError] = useState(false);
  const active = useRef<AbortController | null>(null);

  const load = useCallback(async (manual = false) => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setPending(true);
    try {
      const response = await fetch(endpoint, {
        method: manual ? 'POST' : 'GET',
        headers: manual ? { 'X-Investing-Refresh': '1' } : {},
        signal: controller.signal,
      });
      if (!response.ok) throw new Error('Portfolio request failed');
      const next: Snapshot<T> = await response.json();
      setSnapshot(next);
      setNetworkError(false);
    } catch {
      if (!controller.signal.aborted) setNetworkError(true);
    } finally {
      if (active.current === controller) {
        active.current = null;
        setPending(false);
      }
    }
  }, [endpoint]);

  useEffect(() => {
    const refreshIfVisible = () => {
      if (document.visibilityState === 'visible') void load();
    };
    void load();
    const timer = autoRefresh ? window.setInterval(refreshIfVisible, 60_000) : undefined;
    if (autoRefresh) {
      document.addEventListener('visibilitychange', refreshIfVisible);
      window.addEventListener('focus', refreshIfVisible);
    }
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshIfVisible);
      window.removeEventListener('focus', refreshIfVisible);
      active.current?.abort();
      active.current = null;
    };
  }, [load, autoRefresh]);

  return { snapshot, pending, networkError, refresh: () => void load(true) };
}

export function formatMoney(value: string | number | null | undefined, currency = 'USD') {
  if (value == null) return '—';
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(Number(value));
}

export function aggregate(accounts: Account[]): Balance | null {
  const currency = accounts[0]?.balance?.currency;
  if (!currency || accounts.some(account => account.balance?.currency !== currency)) return null;
  const sum = (field: 'total' | 'cash' | 'equity' | 'crypto') => {
    let cents = 0;
    for (const account of accounts) {
      const value = account.balance?.[field];
      if (value == null) return null;
      cents += Math.round(Number(value) * 100);
    }
    return String(cents / 100);
  };
  const total = sum('total');
  return total === null ? null : { currency, total, cash: sum('cash'), equity: sum('equity'), crypto: sum('crypto') };
}

export function accountLabel(account: AccountIdentity, index: number) {
  return account.name?.trim() || typeLabel(account.type) || `Account ${index + 1}`;
}

export function typeLabel(value: string | null) {
  if (!value) return '';
  const abbreviations: Record<string, string> = { ira: 'IRA', roth: 'Roth', rhs: 'RHS' };
  return value.toLowerCase().split(/[_\s-]+/).filter(Boolean)
    .map(word => abbreviations[word] ?? word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
}

export function updatedLabel(value: string) {
  const date = new Date(value);
  const today = date.toDateString() === new Date().toDateString();
  return new Intl.DateTimeFormat('en-US', {
    ...(today ? {} : { month: 'short', day: 'numeric' }),
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
  }).format(date);
}

export const formatGain = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', signDisplay: 'exceptZero' }).format;
