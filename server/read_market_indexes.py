"""Read only the public index series used by the Market Context board."""
import json
from datetime import date, datetime, timedelta, timezone

from tools.robinhood_mcp_client import RobinhoodMCPClient, load_tokens

SYMBOLS = {"VIX": "vix", "SPX": "spx", "NDX": "ndx"}


def read_indexes():
    credentials = load_tokens()
    client = RobinhoodMCPClient(credentials["access_token"])
    client._ensure_fresh_token()
    quotes = client.call_tool("get_index_quotes", {"symbols": list(SYMBOLS)})["data"]["quotes"]
    instruments = [item["instrument_id"] for item in quotes if item["symbol"] in SYMBOLS]
    if not instruments:
        raise ValueError("No index instruments")
    start = (datetime.now(timezone.utc).date() - timedelta(days=390)).isoformat()
    data = client.call_tool("get_index_historicals", {
        "instrument_ids": instruments, "start_time": start, "interval": "day",
    })["data"]["results"]
    result = {}
    for item in data:
        metric = SYMBOLS.get(item["symbol"])
        if not metric:
            continue
        points = {}
        for bar in item["bars"]:
            stamp = date.fromisoformat(bar["begins_at"][:10])
            # The provider carries the preceding close through weekends.
            if stamp.weekday() < 5 and bar.get("close_value") is not None:
                value = float(bar["close_value"])
                if 0 < value < 1_000_000:
                    points[stamp.isoformat()] = value
        if points:
            result[metric] = [{"date": stamp, "value": points[stamp]} for stamp in sorted(points)]
    if not result:
        raise ValueError("No index observations")
    return {"series": result}


if __name__ == "__main__":
    try:
        print(json.dumps(read_indexes()))
    except Exception:
        print(json.dumps({"error": "Index history could not be refreshed."}))
