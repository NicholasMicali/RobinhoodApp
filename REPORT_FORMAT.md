# Report format

Publish a JSON document with a title and one or more blocks. The app renders blocks in their written order. Optional fields are `summary`, `tags`, `snapshotIds`, and `sources`. The publishing command sets the ID and edit times. Replace the example snapshot ID with one returned by a real capture, or omit `snapshotIds` for research that uses only public sources.

```json
{
  "title": "Portfolio concentration review",
  "summary": "A review of quoted holdings across connected accounts.",
  "tags": ["Audit", "Allocation"],
  "snapshotIds": ["41940ce5-1193-47ab-b296-3df0d9563962"],
  "sources": [
    {
      "title": "Robinhood agent tool reference",
      "url": "https://robinhood.com/us/en/support/articles/trading-with-your-agent/",
      "accessedOn": "2026-12-10"
    }
  ],
  "blocks": [
    {
      "type": "markdown",
      "markdown": "## Findings\n\nExplain the result and any coverage gaps."
    },
    {
      "type": "metrics",
      "items": [{ "label": "Accounts reviewed", "value": "4" }]
    },
    {
      "type": "chart",
      "variant": "donut",
      "format": "usd",
      "title": "Quoted holdings by asset class",
      "description": "Example values.",
      "points": [{"label": "Equities", "value": 900}, {"label": "Crypto", "value": 100}]
    },
    {
      "type": "table",
      "title": "Coverage",
      "columns": ["Source", "Status"],
      "rows": [["Holdings", "All connected accounts available"]]
    }
  ]
}
```

- Markdown supports standard Markdown and GitHub-flavored tables and task lists. Use internal paths like `/holdings/equity/AAPL` for asset links and HTTPS URLs for external research. HTML and inline images are omitted.
- Charts support `bar`, `line`, and `donut`. Each chart has one ordered series of labeled numeric points. Use `usd`, `number`, or `percent`; a value of `25` in a percent chart renders as 25%. Supply a clear denominator in the description for allocation charts. Use positive values and a small number of slices for donuts.
- Tables accept strings, numbers, or null. Every row must have the same number of cells as the column list.
- For a fresh capture, pass a comma-separated dataset list to `npm run --silent reports -- snapshot`. Report blocks hold their own numbers and keep rendering those numbers as live data changes.

A `projection` block renders an interactive comparison. Supply a `title`, numeric dollar inputs `startingBalance` and `monthlyContribution`, a whole `years` horizon (1–30), two to four annual percentage values in `rates` (for example `[-5, 0, 5, 8]`), and one to four `targets` with `label` and numeric dollar `amount`. The saved report stores the defaults. Reader edits recalculate the chart and milestone table within the current view.

A `valuation` block renders the EPS × P/E sensitivity matrix. Supply a `title`, optional ticker as `symbol` (an empty string is allowed), `period` (`NTM`, `Next fiscal year`, or `Custom`), a positive `referencePrice` or null, three numeric `eps` values, three positive `multiples`, and an `inputNote` string describing the input source or period.


## Comparison charts and evidence links

A `comparison-chart` has two to six distinct named series. Use `line` for time series or `bar` for grouped comparisons. Each row’s `values` follow the series order. Use `null` for missing observations. `percent` expects percentage points in the same format as a regular chart, so `2.5` displays as 2.5%. The app provides tooltips and the underlying values table.

A `findings` block shows concise text, an optional highlighted value, and evidence links. `block` is a one-based index into the report’s `blocks` array. Use `neutral`, `positive`, or `attention` for the item’s visual treatment. Here is a two-block draft using illustrative figures.

```json
{
  "title": "Exposure comparison",
  "blocks": [
    {
      "type": "findings",
      "title": "What changed",
      "items": [
        {
          "title": "Example exposure increased",
          "value": "+2 pp",
          "detail": "This asset’s share of priced long positions rose from 5% to 7%.",
          "tone": "attention",
          "evidence": [{ "label": "See the comparison", "block": 2 }]
        }
      ]
    },
    {
      "type": "comparison-chart",
      "title": "Share of priced long positions",
      "variant": "bar",
      "format": "percent",
      "series": ["Before", "After"],
      "rows": [
        { "label": "Example asset", "values": [5, 7] },
        { "label": "Other assets", "values": [95, 93] }
      ]
    }
  ]
}
```

Table headers are sortable. Use JSON numbers for values you want sorted numerically and put units in the column heading. Missing values sort last. Links inside Markdown can also target a block by its anchor, such as `#report-block-2`.

`npm run --silent reports -- validate DRAFT.json` checks the complete draft and its referenced snapshots. `npm run --silent reports -- preview DRAFT.json` creates a private, 24-hour preview without adding it to the library. `npm run --silent reports -- save DRAFT.json` publishes it.
