import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Search } from 'lucide-react';
import { assetHref } from './assets';

export function AssetLookup() {
  const [ticker, setTicker] = useState('');
  const [error, setError] = useState('');
  return <form className="asset-lookup" role="search" aria-label="Look up a stock ticker" onSubmit={event => {
    event.preventDefault();
    const symbol = ticker.trim().toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9./_$^-]{0,31}$/.test(symbol)) {
      setError('Enter a stock ticker, such as HNST.');
      return;
    }
    window.location.assign(assetHref({ kind: 'equity', symbol }) + '?view=research');
  }}>
    <label><Search size={16} aria-hidden /><input aria-label="Stock ticker" placeholder="Look up a stock ticker" value={ticker} maxLength={32}
      onChange={event => { setTicker(event.target.value); setError(''); }} /></label>
    <Button type="submit" label="Open asset" />
    {error && <span role="alert">{error}</span>}
  </form>;
}
