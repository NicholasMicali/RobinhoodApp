"""Read dated public earnings events for the next 30 US market calendar days."""
import json
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from read_portfolio import RobinhoodMCPClient, amount, load_tokens, now


def read_calendar():
    client = RobinhoodMCPClient(load_tokens()["access_token"])
    client._ensure_fresh_token()
    start = datetime.now(ZoneInfo("America/New_York")).date()
    end = start + timedelta(days=29)
    data = client.call_tool("get_earnings_calendar", {
        "start_date": start.isoformat(), "end_date": end.isoformat(),
    })["data"]
    rows = data["results"]
    if not isinstance(rows, list) or data.get("next_start_date"):
        raise ValueError("Incomplete earnings calendar")
    events = {}
    for row in rows:
        report = row.get("report") or {}
        symbol, day = row.get("symbol"), report.get("date")
        if not isinstance(symbol, str) or not isinstance(day, str) or not start.isoformat() <= day <= end.isoformat():
            continue
        year, quarter = row.get("year"), row.get("quarter")
        event = {
            "symbol": symbol, "date": day, "year": year, "quarter": quarter,
            "confirmed": report.get("verified") is True,
            "timing": report.get("timing"), "estimate": amount((row.get("eps") or {}).get("estimate")),
        }
        key = (symbol, day, year, quarter)
        if key not in events or event["confirmed"]:
            events[key] = event
    return {"start": start.isoformat(), "end": end.isoformat(), "checkedAt": now(), "events": list(events.values())}


if __name__ == "__main__":
    try:
        print(json.dumps(read_calendar()))
    except Exception:
        print(json.dumps({"error": "The Robinhood earnings calendar could not be loaded."}))
