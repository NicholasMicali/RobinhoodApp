import { LoadingPane } from './loading-pane';
import { useEffect, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';

type Feed = { items: { title: string; url: string; publishedAt: string | null }[]; checkedAt: string; stale: boolean };
const date = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export default function CompanyNews({ symbol }: { symbol: string }) {
  const [feed, setFeed] = useState<Feed>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/assets/news?' + new URLSearchParams({ symbol }), { signal: controller.signal }).then(async response => {
      if (!response.ok) throw Error('News unavailable');
      const result: Feed = await response.json();
      if (!controller.signal.aborted) setFeed(result);
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [symbol]);

  const newsUrl = `https://finance.yahoo.com/quote/${encodeURIComponent(symbol.replaceAll('.', '-'))}/news/`;
  return <section className="report-card company-news" aria-labelledby="company-news-heading">
    <div className="lab-heading"><div><h2 id="company-news-heading">Company news</h2><p>{symbol} headlines via Yahoo Finance</p></div>
      <a href={newsUrl} target="_blank" rel="noreferrer">More headlines <ArrowUpRight size={14} aria-hidden /></a></div>
    {!feed ? (failed ? <p role="status">The headline feed is unavailable.</p> : <LoadingPane label="Loading headlines…" />) : <>
      {feed.stale && <p role="status">Showing cached headlines. The source could not be refreshed.</p>}
      {feed.items.length ? <ul className="company-news-list">
        {feed.items.map(item => <li key={item.url}>
          <a href={item.url} target="_blank" rel="noreferrer">{item.title} <ArrowUpRight size={13} aria-hidden /></a>
          {item.publishedAt && <time dateTime={item.publishedAt}>{date.format(new Date(item.publishedAt))}</time>}
        </li>)}
      </ul> : <p>No headlines in the feed for this ticker.</p>}
    </>}
  </section>;
}
