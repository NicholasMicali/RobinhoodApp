import { lazy, useEffect } from 'react';
import MarketContext from './market-context';

const Macro = lazy(() => import('./macro-dashboard'));

export default function Market({ macro }: { macro: boolean }) {
  useEffect(() => {
    const hash = window.location.hash;
    if (window.location.pathname.startsWith('/analysis')) {
      window.history.replaceState(null, '', (macro ? '/market/macro' : '/market') + window.location.search + hash);
    }
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [macro]);

  return <>
    <nav className="analysis-tabs" aria-label="Market sections">
      <a href="/market" aria-current={!macro ? 'page' : undefined}>Market overview</a>
      <a href="/market/macro" aria-current={macro ? 'page' : undefined}>Macro</a>
    </nav>
    {macro ? <Macro /> : <MarketContext />}
  </>;
}
