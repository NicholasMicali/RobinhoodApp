import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { TradingViewFrame } from './tradingview-frame';
import { ArrowUpRight, LayoutGrid } from 'lucide-react';

const heatmapUrl = 'https://www.tradingview.com/heatmap/stock/';
const settings = {
  dataSource: 'SPX500',
  blockSize: 'market_cap_basic',
  blockColor: 'change',
  grouping: 'sector',
  locale: 'en',
  colorTheme: 'light',
  exchanges: [],
  hasTopBar: false,
  isDataSetEnabled: false,
  isZoomEnabled: true,
  hasSymbolTooltip: true,
  width: '100%',
  height: '100%',
};

export default function TradingViewHeatmap() {
  const [open, setOpen] = useState(true);
  return <section className="report-card tradingview-panel" id="market-heatmap" aria-labelledby="market-heatmap-heading">
    <div className="lab-heading">
      <div><h2 id="market-heatmap-heading">S&amp;P 500 heatmap</h2>
        <p>Companies grouped by sector, sized by market cap and colored by daily price change.</p></div>
      <Button label={open ? 'Hide heatmap' : 'Load TradingView heatmap'} icon={<LayoutGrid size={16} aria-hidden />}
        onClick={() => setOpen(value => !value)} />
    </div>
    {open && <TradingViewFrame kind="heatmap" title="S&P 500 heatmap by TradingView" settings={settings} />}
    <a className="asset-source" href={heatmapUrl} target="_blank" rel="noreferrer">Open on TradingView <ArrowUpRight size={13} aria-hidden /></a>
  </section>;
}
