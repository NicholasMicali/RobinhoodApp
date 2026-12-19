"""Fetch a minimal, read-only snapshot with RobinhoodBot's authenticated client."""

import hashlib
import hmac
import json
import os
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation

from tools.robinhood_mcp_client import RobinhoodMCPAuthError, RobinhoodMCPClient, load_tokens
from tools.robinhood_tools import _as_list


def now():
    return datetime.now(timezone.utc).isoformat()


def pages(client, tool, arguments, collection):
    items = []
    cursors = set()
    while True:
        response = client.call_tool(tool, arguments)
        data = response["data"]
        batch = data[collection]
        if not isinstance(batch, list):
            raise ValueError("Invalid paginated response")
        items.extend(batch)
        cursor = data.get("next") or data.get("next_cursor") or response.get("next")
        if not cursor:
            return items
        if not isinstance(cursor, str) or cursor in cursors or len(cursors) >= 100:
            raise ValueError("Invalid pagination cursor")
        cursors.add(cursor)
        arguments = {**arguments, "cursor": cursor}


def amount(value):
    try:
        number = Decimal(str(value))
        if not number.is_finite():
            return None
        return format(number, "f")
    except (InvalidOperation, ValueError):
        return None


def account_identity(account, key):
    number = account.get("account_number") or account.get("accountNumber")
    if not isinstance(number, str) or not number:
        raise ValueError("Account identifier missing")
    identifier = hmac.new(key, number.encode(), hashlib.sha256).hexdigest()[:24]
    name = account.get("nickname")
    account_type = account.get("brokerage_account_type") or account.get("type")
    return {
        "id": identifier,
        "name": name if isinstance(name, str) else None,
        "type": account_type if isinstance(account_type, str) else None,
        "updatedAt": None,
    }


def read_account(client, account, key):
    row = {**account_identity(account, key), "balance": None}
    try:
        number = account.get("account_number") or account.get("accountNumber")
        data = client.call_tool("get_portfolio", {"account_number": number})["data"]
        currency = data.get("currency")
        total = amount(data.get("total_value"))
        valid_currency = isinstance(currency, str) and len(currency) == 3 and currency.isascii() and currency.isalpha()
        if not valid_currency or total is None:
            return row
        buying = data.get("buying_power") or {}
        crypto_buying = data.get("crypto_buying_power") or {}
        if not isinstance(buying, dict) or str(buying.get("display_currency", currency)).upper() != currency.upper():
            buying = {}
        if not isinstance(crypto_buying, dict):
            crypto_buying = {}
        row["balance"] = {
            "currency": currency.upper(),
            "total": total,
            "cash": amount(data.get("cash")),
            "equity": amount(data.get("equity_value")),
            "crypto": amount(data.get("crypto_value")),
            "buyingPower": amount(buying.get("buying_power")),
            "unleveragedBuyingPower": amount(buying.get("unleveraged_buying_power")),
            "cryptoBuyingPower": amount(crypto_buying.get("buying_power")),
            "pendingDeposits": amount(data.get("pending_deposits")),
        }
        row["updatedAt"] = now()
    except RobinhoodMCPAuthError:
        raise
    except Exception:
        # The browser only receives the status, never upstream errors or payloads.
        return row
    return row


def main(read_snapshot):
    tokens = load_tokens()
    if not tokens.get("access_token"):
        return {"error": "authentication"}
    client = RobinhoodMCPClient(tokens["access_token"])
    try:
        client._ensure_fresh_token()
    except Exception:
        return {"error": "authentication"}

    response = client.call_tool("get_accounts")
    accounts = _as_list(response)
    if not accounts and not (
        isinstance(response, list)
        or isinstance(response, dict)
        and isinstance(response.get("data"), dict)
        and isinstance(response["data"].get("accounts"), list)
    ):
        return {"error": "unavailable"}
    key = bytes.fromhex(os.environ["INVESTING_ACCOUNT_KEY"])
    return {"accounts": read_snapshot(client, accounts, key), "checkedAt": now()}


def run(read_snapshot):
    try:
        print(json.dumps(main(read_snapshot)), flush=True)
    except RobinhoodMCPAuthError:
        print(json.dumps({"error": "authentication"}), flush=True)
    except Exception:
        print(json.dumps({"error": "unavailable"}), flush=True)


if __name__ == "__main__":
    run(lambda client, accounts, key: [read_account(client, account, key) for account in accounts])
