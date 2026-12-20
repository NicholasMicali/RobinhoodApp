"""Load a compact, read-only public company snapshot."""

import json
import re
import sys
from calendar import monthrange
from datetime import date, datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

from read_portfolio import RobinhoodMCPAuthError, RobinhoodMCPClient, amount, load_tokens, now


def section(client, name, args, collection="results"):
    try:
        data = client.call_tool(name, args)["data"][collection]
        return data if isinstance(data, list) else None
    except RobinhoodMCPAuthError:
        raise
    except Exception:
        return None


def quotes(client, symbol):
    rows = section(client, "get_equity_quotes", {"symbols": [symbol]})
    found = next((item for item in rows or [] if item.get("symbol") == symbol), {})
    quote = found.get("quote") or {}
    if not amount(quote.get("last_trade_price")):
        return None
    return {"price": amount(quote.get("last_trade_price")), "timestamp": quote.get("venue_last_trade_time"),
            "previousClose": amount(quote.get("adjusted_previous_close") or quote.get("previous_close"))}


def earnings(client, symbol):
    rows = section(client, "get_earnings_results", {"symbol": symbol})
    if rows is None:
        return None
    return [{
        "year": item.get("year"), "quarter": item.get("quarter"),
        "estimate": amount((item.get("eps") or {}).get("estimate")),
        "actual": amount((item.get("eps") or {}).get("actual")),
        "date": (item.get("report") or {}).get("date"),
        "verified": (item.get("report") or {}).get("verified") is True,
        "timing": (item.get("report") or {}).get("timing"),
    } for item in rows if item.get("symbol") == symbol]


def filings(client, symbol):
    rows = section(client, "get_sec_filing_index", {"symbol": symbol}, "filings")
    if rows is None:
        return None
    output = []
    for row in rows:
        cik, accession = row.get("cik"), row.get("accession_number")
        if row.get("form_type") not in ("10-K", "10-Q", "8-K", "10-K/A", "10-Q/A"):
            continue
        if not isinstance(cik, str) or not cik.isdigit() or not isinstance(accession, str) or not re.fullmatch(r"\d{10}-\d{2}-\d{6}", accession):
            continue
        url = f"https://www.sec.gov/Archives/edgar/data/{int(cik)}/{accession.replace('-', '')}/{accession}-index.htm"
        output.append({"form": row["form_type"], "date": row.get("date_filed"), "url": url})
    return sorted(output, key=lambda row: row["date"] or "", reverse=True)[:6]


def months_before(day, months):
    month_index = day.year * 12 + day.month - 1 - months
    year, month = divmod(month_index, 12)
    month += 1
    return date(year, month, min(day.day, monthrange(year, month)[1]))


def batch_price_changes(client, symbols):
    now_ny = datetime.now(ZoneInfo("America/New_York"))
    today = now_ny.date()
    start = months_before(today, 13)
    results = section(client, "get_equity_historicals", {
        "symbols": symbols, "start_time": start.isoformat(), "interval": "day",
        "bounds": "regular", "adjustment_type": "split",
    })
    changes = {}
    for row in results or []:
        symbol = row.get("symbol")
        if symbol in symbols:
            changes[symbol] = summarize_prices(row.get("bars") or [], today, now_ny.hour >= 16)
    return changes if results is not None else None


def replay_prices(client, symbols, start, end):
    rows = section(client, "get_equity_historicals", {
        "symbols": symbols, "start_time": start, "end_time": end, "interval": "day",
        "bounds": "regular", "adjustment_type": "split",
    })
    if rows is None:
        raise ValueError("Equity history unavailable")
    session = datetime.now(ZoneInfo("America/New_York"))
    cutoff = session.date().isoformat()
    output = {}
    for row in rows:
        if row.get("symbol") not in symbols:
            continue
        points = {}
        for bar in row.get("bars") or []:
            stamp = str(bar.get("begins_at", ""))[:10]
            price = amount(bar.get("close_price"))
            if start <= stamp <= end and (stamp < cutoff or (stamp == cutoff and session.hour >= 16)) and price and Decimal(price) > 0:
                points[stamp] = float(price)
        output[row["symbol"]] = [{"date": stamp, "value": points[stamp]} for stamp in sorted(points)]
    return output


def holding_sectors(client, symbols):
    # Keep fundamentals batches bounded independently of the historical feed.
    sectors = {}
    for offset in range(0, len(symbols), 20):
        batch = symbols[offset:offset + 20]
        rows = section(client, "get_equity_fundamentals", {"symbols": batch})
        for row in rows or []:
            sector = row.get("sector")
            if row.get("symbol") in batch and isinstance(sector, str) and sector.strip():
                sectors[row["symbol"]] = sector.strip()
    return sectors


def summarize_prices(bars, today, session_closed):
    prices = {}
    for bar in bars:
        try:
            # Robinhood's daily bars use UTC dates, including midnight timestamps.
            day = date.fromisoformat(bar["begins_at"][:10])
            close = amount(bar.get("close_price"))
            if close and Decimal(close) > 0 and (day < today or (day == today and session_closed)):
                prices[day] = Decimal(close)
        except (KeyError, TypeError, ValueError):
            continue
    if not prices:
        return None
    last = max(prices)
    days = sorted(prices, reverse=True)[1:]
    targets = {
        "1D": days[0] if days else None, "1W": last - timedelta(days=7),
        "1M": months_before(last, 1), "3M": months_before(last, 3),
        "YTD": date(last.year, 1, 1) - timedelta(days=1), "1Y": months_before(last, 12),
    }
    periods = []
    for label, target in targets.items():
        base = next((day for day in days if target is not None and day <= target), None)
        if base is not None and (target - base).days <= 7:
            periods.append({"label": label, "from": base.isoformat(),
                            "percent": float((prices[last] / prices[base] - 1) * 100)})
    return {"through": last.isoformat(), "periods": periods}



def research(symbol):
    client = RobinhoodMCPClient(load_tokens()["access_token"])
    client._ensure_fresh_token()
    rows = section(client, "get_equity_fundamentals", {"symbols": [symbol]})
    fundamentals = next((item for item in rows or [] if item.get("symbol") == symbol), {})
    return {
        "symbol": symbol, "checkedAt": now(), "quote": quotes(client, symbol),
        "fundamentals": {"sector": fundamentals.get("sector"), "industry": fundamentals.get("industry"),
                         "marketCap": amount(fundamentals.get("market_cap")), "trailingPE": amount(fundamentals.get("pe_ratio"))}
        if fundamentals else None,
        "earnings": earnings(client, symbol), "filings": filings(client, symbol),
        "priceChanges": (batch_price_changes(client, [symbol]) or {}).get(symbol),
    }


if __name__ == "__main__":
    try:
        if sys.argv[1] == "--changes":
            client = RobinhoodMCPClient(load_tokens()["access_token"])
            client._ensure_fresh_token()
            symbols = sys.argv[2:]
            sectors = holding_sectors(client, symbols)
            changes = batch_price_changes(client, symbols)
            print(json.dumps({"changes": changes, "sectors": sectors}))
        elif sys.argv[1] == "--sectors":
            client = RobinhoodMCPClient(load_tokens()["access_token"])
            client._ensure_fresh_token()
            print(json.dumps({"sectors": holding_sectors(client, sys.argv[2:])}))
        elif sys.argv[1] == "--replay":
            client = RobinhoodMCPClient(load_tokens()["access_token"])
            client._ensure_fresh_token()
            print(json.dumps(replay_prices(client, sys.argv[4:], sys.argv[2], sys.argv[3])))
        else:
            print(json.dumps(research(sys.argv[1])))
    except Exception:
        print(json.dumps({"error": "Company research could not be refreshed."}))
