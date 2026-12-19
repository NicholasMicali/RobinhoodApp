"""Read Robinhood lists or the items of one list."""
import json
import sys

from read_portfolio import RobinhoodMCPClient, load_tokens


def read(list_id=None):
    client = RobinhoodMCPClient(load_tokens()["access_token"])
    client._ensure_fresh_token()
    if list_id:
        rows = client.call_tool("get_watchlist_items", {"list_id": list_id})["data"]["items"]
        return {"items": [
            {"id": row["object_id"], "kind": row.get("object_type"), "symbol": row.get("symbol")}
            for row in rows
        ]}
    rows = client.call_tool("get_watchlists")["data"]["watchlists"]
    return {"lists": [
        {"id": row["id"], "name": row.get("display_name") or "Untitled list",
         "description": row.get("display_description"), "count": row.get("item_count")}
        for row in rows
    ]}


if __name__ == "__main__":
    try:
        print(json.dumps(read(*sys.argv[1:])))
    except (KeyError):
        print(json.dumps({"error": "unavailable"}))
    except Exception:
        print(json.dumps({"error": "unavailable"}))
