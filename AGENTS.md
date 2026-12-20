# Investing project

Investing is a local React and Astryx app. Its Robinhood adapter exposes read-only portfolio, holdings, activity, and performance data. Use the Reports workflow below when the user asks for analysis, an audit, or research to view in the app. A reporting request normally produces a report without requiring source-code edits.

## Goals report

Keep the pinned Goals report as the place for the user's investment targets and contribution assumptions. Preserve their stated targets and assumptions unless asked to change them. Update the existing report when asked to refresh progress. Use a fresh portfolio snapshot and keep the projection assumptions explicit. The commands `npm run --silent reports -- pin REPORT_ID` and `npm run --silent reports -- unpin REPORT_ID` manage the pin.

## Audit and publish

Use the local app at http://127.0.0.1:5173. Start it with `npm run dev` if needed. Run `npm run --silent reports -- help` for the CLI.

1. Capture only the evidence needed. Use `reports -- snapshot portfolio,holdings` for a portfolio review. Add `activity`, `performance`, `unrealized`, `market`, `earnings`, or `macro` when useful. The examples use the `npm run --silent` prefix.
2. Use `reports -- accounts` for current opaque account IDs. Scope captures with repeatable `--account ID` or `--symbol TICKER`. Performance defaults to three months. Use `--span ytd` for year to date. Optional `--from` and `--to` filter order or trade dates in Pacific time within the upstream window. The app removes account-level realized totals when filtering individual trades. Balances remain account totals. The Activity feed covers equity orders over 90 days.
3. Use `reports -- asset SYMBOL` for company data, daily closes, linked headlines, position detail, thesis, and saved work. Use `--kind crypto` for a crypto position and its local workspace. Run `reports -- show-snapshot ID` to inspect the evidence. Check each dataset’s coverage and timestamps. Missing balances, prices, and cost basis are unknown. Treat a cached quote according to its observation date.
4. Use `reports -- snapshots` to find an earlier capture, and `reports -- compare BEFORE_ID AFTER_ID` for aggregate position quantity, value, and allocation changes across matching scopes. Account IDs are scoped to the running server. Do not infer account identity across restarts. Portfolio weights need a named denominator. Position value changes can include prices and trades.
5. Use primary sources for external research when appropriate. Keep personal account fields out of external search queries. Add source links and structured `assets` entries for ticker-specific reports. Use [the report format](REPORT_FORMAT.md) to build the draft. Favor a few evidence-linked findings, a comparison chart when useful, and a sortable table for details.
6. Write the draft JSON to a temporary file. Attach the snapshot IDs that informed it. Run `reports -- validate DRAFT.json` for schema and snapshot checks, or `reports -- preview DRAFT.json` to render it in the app for 24 hours. Preview URLs stay outside the Reports library.
7. Publish with `reports -- save DRAFT.json`. Verify the report appears in the library and share its URL. For an explicit revision, use `reports -- show REPORT_ID` to read the current version, create a complete revised draft, and use `reports -- save DRAFT.json REPORT_ID`.

Reports, previews, and snapshots are stored locally in the git-ignored `.investing` directory. Robinhood sign-in remains in the existing backend. Never place credentials or unmasked account identifiers in reports.
