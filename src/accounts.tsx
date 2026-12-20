import { lazy, Suspense } from 'react';

import { LoadingPane } from './loading-pane';

const tabs = {
  performance: { label: 'Performance', View: lazy(() => import('./performance')) },
  activity: { label: 'Activity', View: lazy(() => import('./activity')) },
  watchlists: { label: 'Watchlists', View: lazy(() => import('./watchlists')) },
};
export type AccountTab = keyof typeof tabs;

export default function Accounts({ tab }: { tab: AccountTab }) {
  const { View, label } = tabs[tab];
  return <>
    <nav className="analysis-tabs" aria-label="Account sections">
      {(Object.keys(tabs) as AccountTab[]).map(id => <a key={id} href={'/accounts/' + id}
        aria-current={id === tab ? 'page' : undefined}>{tabs[id].label}</a>)}
    </nav>
    <Suspense fallback={<LoadingPane label={'Loading ' + label + '…'} kind="page" />}>
      <View />
    </Suspense>
  </>;
}
