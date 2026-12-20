# Investing

A local React and Astryx dashboard for viewing Robinhood brokerage accounts.

## Run locally

Use Node 22.12 or later.

```sh
npm ci
npm run dev
```

Open [the local Overview](http://127.0.0.1:5173/). The app uses the existing RobinhoodBot client and sign-in from `~/Documents/RobinhoodBot`, with Python at `.venv/bin/python` inside that project. Set `ROBINHOOD_BOT_DIR` or `ROBINHOOD_PYTHON` in your shell to override those locations. If Robinhood requests sign-in again, use the existing RobinhoodBot authentication script and then refresh the Overview.

The server uses read-only Robinhood tools for account data, watchlists, and market research. OAuth credentials stay in the bot's existing cache, which its client may update during a normal token refresh. The local API returns only the display fields the app needs, with opaque account IDs.

[Holdings](http://127.0.0.1:5173/holdings) covers open equity and linked crypto positions. All accounts groups matching symbols by asset class and adds their quantities and estimated market values. Estimates use Robinhood's last equity trade price or crypto mark. Switch between Table, Map, and Sectors under the same account filter. Map shows position size and equity price changes, and Sectors groups priced long positions using Robinhood’s ticker-level classifications. Select a ticker in any view for an account breakdown and links to Position and Research. Cash, options, and other asset classes are outside the holdings view.

[Activity](http://127.0.0.1:5173/activity) shows equity orders updated in the last 90 days across the connected accounts. Filter by account, order status, symbol, and date range. The API follows Robinhood’s order-history cursors, and the page groups orders by local date.

[Performance](http://127.0.0.1:5173/performance) shows Robinhood’s realized P&L summaries and paginated trade detail for the selected account scope and period. The date filter uses presets shared by both Robinhood endpoints. Check open positions to estimate current unrealized equity P&L from recent quotes and tax lots whose quantities match the open position and whose cost fields reconcile within rounding precision. Unverified positions are excluded from the estimate.

Select an asset in Holdings to open its workspace. Use ticker lookup from Overview or Holdings to open Research for a stock even if you do not own it. Research shows Robinhood company data, split-adjusted price changes from 1D to 1Y, recent EPS, and SEC filings, alongside saved valuation models and reports. The Thesis tab keeps local notes, evidence that could strengthen or weaken the thesis, a checkpoint, and a review date. The Position tab shows account positions and related orders. The asset link includes its asset class and symbol, so it can be bookmarked and opens the same asset across all accounts. The page shows up to 90 days of related orders and realized trade P&L over Robinhood’s three-month window. Equity cost basis uses reconciled open tax lots; crypto positions show mark price and units held for sell orders.

[Watchlists](http://127.0.0.1:5173/watchlists) displays your Robinhood lists and lets you create separate app-local lists by typing or pasting stock and ETF tickers.

The Overview refreshes every minute while visible and checks freshness when you return to the tab. The Refresh button requests a new snapshot immediately. If a refresh fails, any previous account balances are marked as stale. Combined balances require current data for every account in the same currency.

```sh
npm run build
npm run preview
```

Preview serves the built UI and the local API at [127.0.0.1:4173](http://127.0.0.1:4173/). The app is designed for single-user localhost use.

## Reports

Open the [Reports library](http://127.0.0.1:5173/reports) to browse saved reports by last edit. A new Codex session in the project can follow [AGENTS.md](AGENTS.md) to capture live data, research findings, and publish [Markdown, metrics, tables, and charts](REPORT_FORMAT.md). Run `npm run reports -- help` for the publishing commands. Use **Generate briefing** on Overview to save a dated report with recent price moves, upcoming earnings, and thesis checkpoints. The briefing is assembled locally from a saved snapshot.

## Analysis

Open [Analysis](http://127.0.0.1:5173/analysis) for Market Context. Edit, reorder, and save cards drawn from the daily Treasury yield curve and Robinhood index history. Publish a dated copy to Reports or copy a research prompt.

[Portfolio Lab](http://127.0.0.1:5173/analysis/portfolio-lab) shows Account Overlap using live holdings and compares up to eight equities using daily-return correlation, annualized volatility, and max drawdown. Shock scenarios apply a hypothetical move to one holding or sector across all accounts and can save the assumptions, impact chart, and position snapshot to Reports. [Market Replay](http://127.0.0.1:5173/analysis#market-replay) in Market Context compares up to four stock or ETF holdings with the S&P 500 over a date range within the past year. Nasdaq-100, VIX, and 10-year Treasury series share the same timeline. Price comparisons start at the first shared close and exclude dividends.

[Earnings](http://127.0.0.1:5173/analysis/earnings) shows the next 30 days of Robinhood earnings events for holdings and both Robinhood and local watchlists, with confirmed and estimated dates labeled.

Open [Models](http://127.0.0.1:5173/analysis/models) for portfolio projections and manual EPS × P/E sensitivity models. New projections use the saved defaults from a pinned projection report when available. Save a named scenario to reopen and revise it. Publishing sends a copy of the current assumptions and interactive chart to Reports. Scenario and report data live in the local `.investing` directory.

## Local data

Saved reports, snapshots, scenarios, the market board, theses, and app watchlists are stored in the git-ignored `.investing/` directory by default. Set `INVESTING_DATA_DIR` to use a different location. Robinhood credentials are managed by the separate RobinhoodBot project.
