import { readAssetThesis } from './asset-api.mjs';
import { listRecords, saveReport, saveSnapshot } from './report-store.mjs';
import { assetSchema } from '../shared/asset-schema.mjs';

const marketDay = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeZone: 'America/New_York' });
const localDay = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeZone: 'America/Los_Angeles' });
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format;
const pct = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 2, signDisplay: 'exceptZero' }).format;

function offset(day, days) {
  return new Date(Date.parse(day) + days * 86400000).toISOString().slice(0, 10);
}

function holdingValues(accounts) {
  const held = new Map();
  for (const account of accounts) {
    for (const position of account.positions) {
      const asset = assetSchema.safeParse(position);
      if (!asset.success) continue;
      const id = asset.data.kind + ':' + asset.data.symbol;
      const prior = held.get(id);
      const value = position.marketValue === null || !Number.isFinite(Number(position.marketValue)) || position.marketValue === undefined
        ? null : Number(position.marketValue);
      held.set(id, { ...asset.data, value: value === null || prior?.value === null ? null : (prior?.value ?? 0) + value });
    }
  }
  return [...held.values()];
}

async function watchlistCoverage(readWatchlists) {
  const [local, remote] = await Promise.allSettled([
    listRecords('watchlists', row => row.symbols),
    readWatchlists(),
  ]);
  const symbols = new Set(local.status === 'fulfilled' ? local.value.flat() : []);
  let incomplete = local.status === 'rejected' || remote.status === 'rejected' || !remote.value?.lists;
  if (remote.value?.lists) {
    const items = await Promise.all(remote.value.lists.filter(list => list.count !== 0).map(list => readWatchlists(list.id)));
    for (const response of items) {
      if (!response.items) incomplete = true;
      for (const item of response.items ?? []) {
        if (['instrument', 'equity', 'stock'].includes(item.kind)) symbols.add(item.symbol);
      }
    }
  }
  const assets = [...symbols].flatMap(symbol => {
    const result = assetSchema.safeParse({ kind: 'equity', symbol });
    return result.success ? [result.data] : [];
  });
  return { assets, incomplete };
}

function moveRows(history, held) {
  const dates = [...new Set(Object.values(history).flatMap(points => points.map(point => point.date)))].sort().slice(-2);
  if (dates.length !== 2) return { dates, moves: [] };
  const moves = held.flatMap(asset => {
    const closes = (history[asset.symbol] ?? []).filter(point => dates.includes(point.date));
    if (closes.length !== 2) return [];
    return [{ ...asset, change: closes[1].value / closes[0].value - 1 }];
  });
  moves.sort((a, b) => Math.abs(b.change) - Math.abs(a.change) || a.symbol.localeCompare(b.symbol));
  return { dates, moves };
}

function checkpointText(value) {
  return (value ?? '').replace(/\s+/g, ' ').trim().slice(0, 180);
}

function link(asset, view) {
  return `[${asset.symbol}](/holdings/${asset.kind}/${encodeURIComponent(asset.symbol)}?view=${view})`;
}

export async function generateBriefing({ readPortfolio, readHoldings, equityHistory, earningsCalendar, readWatchlists }) {
  const now = new Date();
  const day = localDay.format(now);
  const end = marketDay.format(now);
  const [portfolio, holdings, calendar, watchlists] = await Promise.all([
    readPortfolio(true), readHoldings(true), earningsCalendar(false), watchlistCoverage(readWatchlists),
  ]);
  const fresh = holdings.accounts.filter(account => !account.stale && Array.isArray(account.positions));
  if (!fresh.length) return null;

  const held = holdingValues(fresh);
  const equities = held.filter(asset => asset.kind === 'equity');
  const watched = new Set(watchlists.assets.map(asset => asset.symbol));
  const heldSymbols = new Set(equities.map(asset => asset.symbol));
  const assets = [...new Map([...watchlists.assets, ...held].map(asset => [asset.kind + ':' + asset.symbol, asset])).values()];
  const batches = Array.from({ length: Math.ceil(equities.length / 75) }, (_, index) =>
    equities.slice(index * 75, (index + 1) * 75).map(asset => asset.symbol));
  const [historyBatches, thesisRows] = await Promise.all([
    Promise.all(batches.map(symbols => equityHistory(symbols, offset(end, -10), end))),
    Promise.all(assets.map(async asset => {
      try { return { asset, thesis: await readAssetThesis(asset) }; }
      catch { return { asset, failed: true }; }
    })),
  ]);
  const history = Object.assign({}, ...historyBatches.filter(batch => !batch.error));
  const { dates, moves } = moveRows(history, equities);
  const events = (calendar.events ?? []).filter(event => heldSymbols.has(event.symbol) || watched.has(event.symbol))
    .sort((a, b) => a.date.localeCompare(b.date) || a.symbol.localeCompare(b.symbol));
  const checkpoints = thesisRows.filter(({ thesis }) => thesis?.reviewDate && thesis.reviewDate <= offset(day, 14))
    .sort((a, b) => a.thesis.reviewDate.localeCompare(b.thesis.reviewDate));
  const balances = portfolio.accounts.filter(account => !account.stale && account.balance?.currency === 'USD'
    && account.balance.total != null && Number.isFinite(Number(account.balance.total)));
  const total = balances.length && balances.length === portfolio.accounts.length
    && portfolio.accounts.length === holdings.accounts.length
    ? usd(balances.reduce((sum, account) => sum + Number(account.balance.total), 0)) : 'Unavailable';
  const featured = moves.slice(0, 8);
  const upcoming = events.slice(0, 12);
  const reviews = checkpoints.slice(0, 12);
  const warnings = [
    fresh.length < holdings.accounts.length && 'Some accounts could not be refreshed. Position values and moves use available fresh accounts.',
    watchlists.incomplete && 'Some watchlists were unavailable.',
    historyBatches.some(batch => batch.error) && 'Some historical quotes could not be loaded.',
    calendar.error && 'The earnings calendar was unavailable.',
    thesisRows.some(row => row.failed) && 'Some thesis notes could not be read.',
  ].filter(Boolean);

  const blocks = [{
    type: 'metrics', items: [
      { label: 'Portfolio value', value: total, detail: 'Fresh USD balances across all connected accounts' },
      { label: 'Accounts with fresh holdings', value: `${fresh.length} / ${holdings.accounts.length}` },
      { label: 'Equities with comparable closes', value: `${moves.length} / ${equities.length}` },
      { label: 'Upcoming earnings', value: calendar.error ? 'Unavailable' : String(events.length) },
    ],
  }, {
    type: 'markdown', markdown: `## Biggest price moves\n${featured.length
      ? `Ranked by absolute price change between ${dates[0]} and ${dates[1]}. Position values are from the fresh holdings snapshot. Prices are split-adjusted daily equity closes and exclude dividends.\n\n${featured.map(asset => `- ${link(asset, 'research')} · **${pct(asset.change)}** · ${asset.value === null ? 'Position value unavailable' : usd(asset.value) + ' held'}`).join('\n')}`
      : 'Comparable daily closes were unavailable for the held equities.'}`,
  }, {
    type: 'markdown', markdown: `## Upcoming earnings\n${upcoming.length
      ? upcoming.map(event => `- ${event.date} · ${link({ kind: 'equity', symbol: event.symbol }, 'research')} · ${event.confirmed ? 'Confirmed' : 'Estimated'} · ${heldSymbols.has(event.symbol) ? 'Held' : 'Watched'}`).join('\n')
      : calendar.error ? 'Robinhood earnings dates were unavailable.' : 'No matching earnings events in the available 30-day calendar.'}\n\n[Open the earnings calendar](/analysis/earnings)`,
  }, {
    type: 'markdown', markdown: `## Thesis checkpoints\n${reviews.length
      ? reviews.map(({ asset, thesis }) => `- ${thesis.reviewDate} · ${link(asset, 'thesis')} · ${thesis.reviewDate < day ? 'Overdue' : 'Due within 14 days'}${checkpointText(thesis.checkpoint) ? ' · ' + checkpointText(thesis.checkpoint) : ''}`).join('\n')
      : 'No overdue or upcoming review dates in the next 14 days for the held and watched assets checked.'}`,
  }];
  if (warnings.length) blocks.push({ type: 'markdown', markdown: '## Data coverage\n' + warnings.map(warning => '- ' + warning).join('\n') });

  const snapshot = await saveSnapshot({
    portfolio, holdings, dailyCloses: history,
    earnings: { start: calendar.start, end: calendar.end, checkedAt: calendar.checkedAt, events, error: calendar.error },
    thesisCheckpoints: checkpoints.map(({ asset, thesis }) => ({ asset, reviewDate: thesis.reviewDate, checkpoint: checkpointText(thesis.checkpoint), editedAt: thesis.editedAt })),
    watchlistCoverage: { incomplete: watchlists.incomplete },
  });
  const references = [
    ...featured, ...upcoming.map(event => ({ kind: 'equity', symbol: event.symbol })), ...reviews.map(row => row.asset),
  ];
  const report = await saveReport({
    title: `Portfolio briefing · ${day}`,
    summary: 'Latest daily price moves, upcoming earnings, and thesis reviews across your portfolio.',
    tags: ['Briefing', 'Portfolio'],
    assets: [...new Map(references.map(asset => [asset.kind + ':' + asset.symbol, asset])).values()].slice(0, 24),
    sources: [{ title: 'Robinhood agent data', url: 'https://robinhood.com/us/en/support/articles/trading-with-your-agent/' }],
    snapshotIds: [snapshot.id], blocks,
  });
  const { id, title, summary, editedAt } = report;
  return { id, title, summary, editedAt };
}
