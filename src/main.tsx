import { lazy, Suspense, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Theme } from '@astryxdesign/core/theme';
import { neutralTheme } from '@astryxdesign/theme-neutral/built';
import { Overview } from './overview';
import { Workspace } from './workspace';
import type { AccountTab } from './accounts';
import { LoadingPane } from './loading-pane';
import { assetFromPath } from './assets';
import './styles.css';

const pages = {
  '/': { title: 'Overview', View: Overview },
  '/holdings': { title: 'Holdings', View: lazy(() => import('./holdings')) },

};

const Accounts = lazy(() => import('./accounts'));
const Position = lazy(() => import('./asset-workspace'));
const Reports = lazy(() => import('./reports'));
const Market = lazy(() => import('./market'));
const Analysis = lazy(() => import('./analysis'));
const pathname = window.location.pathname.replace(/\/$/, '') || '/';
const alias = pathname.slice(1);
const accountRoute = pathname.startsWith('/accounts/') ? pathname.slice('/accounts/'.length) : alias;
const accountTab: AccountTab | null = accountRoute === 'activity' || accountRoute === 'performance' || accountRoute === 'watchlists'
  ? accountRoute : pathname === '/accounts' ? 'performance' : null;
if (accountTab && !pathname.startsWith('/accounts/')) {
  window.history.replaceState(null, '', '/accounts/' + accountTab + window.location.search + window.location.hash);
}
const path = pathname === '/holdings' ? pathname : '/';
const { title, View } = pages[path];
const asset = assetFromPath(pathname);
const missingAsset = pathname.startsWith('/holdings/') && !asset;
const isReports = pathname === '/reports' || pathname.startsWith('/reports/');
const reportId = pathname === '/reports' ? undefined : pathname.slice('/reports/'.length);
const legacyMarket = pathname === '/analysis/market' || pathname === '/analysis/macro'
  || (pathname === '/analysis' && window.location.hash.startsWith('#market-'));
const isMarket = pathname === '/market' || pathname === '/market/macro' || legacyMarket;
const isMacro = pathname === '/market/macro' || pathname === '/analysis/macro';
const isAnalysis = !isMarket && (pathname === '/analysis' || pathname.startsWith('/analysis/'));
const analysisRoute = pathname === '/analysis' ? undefined : pathname.slice('/analysis/'.length);
const heading = accountTab ? accountTab[0].toUpperCase() + accountTab.slice(1) : isMarket ? (isMacro ? 'Macro' : 'Market') : isAnalysis ? 'Analysis' : isReports ? 'Reports' : asset?.symbol ?? (missingAsset ? 'Position unavailable' : title);
document.title = `${heading} · Investing`;

function applyAppearance(appearance: string) {
  document.documentElement.dataset.appearance = appearance;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content',
    getComputedStyle(document.documentElement).getPropertyValue('--canvas').trim());
}

function initialAppearance() {
  try {
    const saved = localStorage.getItem('portfolio-appearance');
    if (saved === 'slate' || saved === 'light' || saved === 'dark') return saved;
  } catch {
    // Appearance still works when browser storage is blocked.
  }
  return 'slate';
}

const initial = initialAppearance();
applyAppearance(initial);

function App() {
  const [appearance, setAppearance] = useState(initial);

  function changeAppearance(value: string) {
    applyAppearance(value);
    setAppearance(value);
    try {
      localStorage.setItem('portfolio-appearance', value);
    } catch {
      // Keep the selection for the current page.
    }
  }

  return (
    <Theme theme={neutralTheme} mode={appearance === 'dark' ? 'dark' : 'light'}>
      <Workspace appearance={appearance} onAppearanceChange={changeAppearance} page={accountTab ? '/accounts' : isMarket ? '/market' : isAnalysis ? '/analysis' : isReports ? '/reports' : asset || missingAsset ? '/holdings' : path}>
        <Suspense fallback={<LoadingPane label={`Loading ${heading}…`} kind="page" />}>
          {accountTab ? <Accounts tab={accountTab} /> : isMarket ? <Market macro={isMacro} /> : isAnalysis ? <Analysis route={analysisRoute} /> : isReports ? <Reports id={reportId} /> : asset ? <Position asset={asset} />
            : missingAsset ? <><h1>Position unavailable</h1><p><a href="/holdings">Back to Holdings</a></p></>
            : <View />}
        </Suspense>
      </Workspace>
    </Theme>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
