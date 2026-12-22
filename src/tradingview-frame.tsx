import { useTheme } from '@astryxdesign/core/theme';

const embeds = {
  heatmap: {
    script: 'embed-widget-stock-heatmap.js', url: 'https://www.tradingview.com/heatmap/stock/', label: 'Stock Heatmap',
  },
  news: {
    script: 'embed-widget-timeline.js', url: 'https://www.tradingview.com/news/', label: 'News',
  },
};

export function TradingViewFrame({ kind, title, settings }: {
  kind: keyof typeof embeds; title: string; settings: Record<string, unknown>;
}) {
  const { mode } = useTheme();
  const { script, url, label } = embeds[kind];
  // Prevent widget settings from being interpreted as markup in the isolated frame.
  const config = JSON.stringify({ ...settings, colorTheme: mode }).replaceAll('<', '\\u003c');
  const widget = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>:root{color-scheme:${mode}}html,body{margin:0;height:100%;font:13px system-ui}.tradingview-widget-container{height:100%}.tradingview-widget-container__widget{height:calc(100% - 28px)}.tradingview-widget-copyright{padding:5px 8px}.tradingview-widget-copyright a{color:LinkText}</style></head>
<body><div class="tradingview-widget-container">
<div class="tradingview-widget-container__widget"></div>
<div class="tradingview-widget-copyright"><a href="${url}" target="_blank" rel="noopener nofollow">${label}</a> by TradingView</div>
<script async src="https://s3.tradingview.com/external-embedding/${script}">${config}</script>
</div></body></html>`;
  return <iframe className={`tradingview-${kind}-frame`} title={title} srcDoc={widget}
    sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox" referrerPolicy="no-referrer" />;
}
