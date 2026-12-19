import { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { Theme } from '@astryxdesign/core/theme';
import { neutralTheme } from '@astryxdesign/theme-neutral/built';
import { Overview } from './overview';
import { Workspace } from './workspace';
import { assetFromPath } from './assets';
import './styles.css';

const pages = {
  '/': { title: 'Overview', View: Overview },
  '/holdings': { title: 'Holdings', View: lazy(() => import('./holdings')) },
  '/watchlists': { title: 'Watchlists', View: lazy(() => import('./watchlists')) },
  '/activity': { title: 'Activity', View: lazy(() => import('./activity')) },
  '/performance': { title: 'Performance', View: lazy(() => import('./performance')) },
};

const Position = lazy(() => import('./asset-workspace'));
const Reports = lazy(() => import('./reports'));
const Analysis = lazy(() => import('./analysis'));
const pathname = window.location.pathname.replace(/\/$/, '') || '/';
const path = pathname === '/watchlists' || pathname === '/holdings' || pathname === '/activity' || pathname === '/performance' ? pathname : '/';
const { title, View } = pages[path];
const asset = assetFromPath(pathname);
const missingAsset = pathname.startsWith('/holdings/') && !asset;
const isReports = pathname === '/reports' || pathname.startsWith('/reports/');
const reportId = pathname === '/reports' ? undefined : pathname.slice('/reports/'.length);
const isAnalysis = pathname === '/analysis' || pathname.startsWith('/analysis/');
const analysisRoute = pathname === '/analysis' ? undefined : pathname.slice('/analysis/'.length);
const heading = isAnalysis ? 'Analysis' : isReports ? 'Reports' : asset?.symbol ?? (missingAsset ? 'Position unavailable' : title);
document.title = `${heading} · Investing`;

createRoot(document.getElementById('root')!).render(
  <Theme theme={neutralTheme} mode="light">
    <Workspace page={isAnalysis ? '/analysis' : isReports ? '/reports' : asset || missingAsset ? '/holdings' : path}>
      <Suspense fallback={<p role="status">Loading {heading}…</p>}>
        {isAnalysis ? <Analysis route={analysisRoute} /> : isReports ? <Reports id={reportId} /> : asset ? <Position asset={asset} />
          : missingAsset ? <><h1>Position unavailable</h1><p><a href="/holdings">Back to Holdings</a></p></>
          : <View />}
      </Suspense>
    </Workspace>
  </Theme>,
);
