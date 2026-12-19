# Investing project

Investing is a local React and Astryx app. Its Robinhood adapter exposes read-only portfolio, holdings, activity, and performance data. Use the Reports workflow below when the user asks for analysis, an audit, or research to view in the app. A reporting request normally produces a report without requiring source-code edits.

## Goals report

Keep the pinned Goals report as the place for the user's investment targets and contribution assumptions. Preserve their stated targets and assumptions unless asked to change them. Update the existing report when asked to refresh progress. Use a fresh portfolio snapshot and keep the projection assumptions explicit. The commands `npm run --silent reports -- pin REPORT_ID` and `npm run --silent reports -- unpin REPORT_ID` manage the pin.

## Audit and publish

1. Use the existing local server at http://127.0.0.1:5173. If it is stopped, run `npm run dev` from this project and wait for it to start.
2. Run `npm run --silent reports -- snapshot portfolio,holdings` for current balances and positions. Add `activity`, `performance`, `unrealized`, or `market` to that comma-separated list if the report needs them. Activity is equity orders over 90 days. Performance is three-month realized P&L. Unrealized covers equity positions with reconciled tax lots and can take longer. Market captures the saved Market Context board, its selected daily observations, and feed freshness. Use observation dates to distinguish daily closes from current intraday values.
3. Read the snapshot file printed by the command, or run `npm run --silent reports -- show-snapshot SNAPSHOT_ID`. Use only the data needed for the analysis. Check each dataset's `error` and per-account `stale`, `updatedAt`, and missing values. Missing balances, prices, and basis are unknown. Holdings weights should name the denominator, such as quoted equity and crypto holdings or total portfolio value. Group matching holdings by asset class and symbol. Account IDs are scoped to the running server; do not assume they identify the same account after a server restart.
4. Research external facts when useful or requested. Prefer primary sources and cite what they substantiate. Keep personal account fields out of external search queries. Put research links in `sources` and connect findings to the evidence in the Markdown. Add structured `assets` entries like `{"kind":"equity","symbol":"HNST"}` for ticker-specific reports so they appear in the asset workspace.
5. Write a draft JSON file in a temporary location using [the report format](REPORT_FORMAT.md). Include the IDs of every snapshot that informed the report. Save with `npm run --silent reports -- save DRAFT.json`. The command returns the report ID and browser URL. Verify the saved report appears in the library and give the user its URL.
6. To revise an existing report, inspect it with `npm run --silent reports -- show REPORT_ID`, create a complete revised draft, and use `npm run --silent reports -- save DRAFT.json REPORT_ID`. Create a new report for a new audit unless the user asks for a revision. Use `reports -- list` for saved reports and `reports -- snapshots` for earlier captures.

Reports and snapshots are stored locally in the git-ignored `.investing` directory. Use the CLI to publish so the report schema and edit time are applied. Robinhood sign-in remains in the existing backend. Never place credentials or unmasked account identifiers in reports.
