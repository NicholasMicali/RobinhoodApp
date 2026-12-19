"""Load recent equity order history with the existing read-only connection."""

import hashlib
import hmac
from datetime import datetime, timedelta, timezone

from read_portfolio import RobinhoodMCPAuthError, account_identity, amount, now, pages, run

WINDOW_DAYS = 90


def timestamp(value):
    if not isinstance(value, str):
        return None
    try:
        date = datetime.fromisoformat(value.replace("Z", "+00:00"))
        return date.astimezone(timezone.utc) if date.tzinfo else None
    except ValueError:
        return None


def normalize_order(order, key, account_id):
    identifier = order["id"]
    symbol = order["symbol"]
    if not isinstance(identifier, str) or not isinstance(symbol, str) or not symbol.strip():
        raise ValueError("Invalid order")
    dates = [timestamp(order.get("last_transaction_at")), timestamp(order.get("updated_at")), timestamp(order.get("created_at"))]
    dates.extend(timestamp(fill.get("timestamp")) for fill in order.get("executions") or [])
    updated_at = max((date for date in dates if date is not None), default=None)
    if updated_at is None:
        raise ValueError("No usable order date")
    token = hmac.new(key, f"{account_id}:{identifier}".encode(), hashlib.sha256).hexdigest()[:24]
    filled = amount(order.get("cumulative_quantity"))
    return {
        "id": token,
        "symbol": symbol.strip().upper(),
        "type": order.get("type"),
        "side": order.get("side"),
        "state": order.get("state"),
        "quantity": amount(order.get("quantity")),
        "filledQuantity": filled,
        "averageFillPrice": amount(order.get("average_price")) if filled and float(filled) > 0 else None,
        "updatedAt": updated_at.isoformat(),
    }


def recent_orders(client, account, key, account_id, kind="equity", symbol=None):
    cutoff = datetime.now(timezone.utc) - timedelta(days=WINDOW_DAYS)
    arguments = {"updated_at_gte": cutoff.isoformat(timespec="seconds").replace("+00:00", "Z")}
    if symbol:
        arguments["symbol"] = symbol
    if kind == "crypto":
        number = account.get("rhs_account_number")
        if not number:
            if account.get("rhc_account_number"):
                raise ValueError("Missing linked brokerage ID")
            return []
        raw = pages(client, "get_crypto_orders", {**arguments, "rhs_account_number": number}, "results")
    else:
        number = account.get("account_number") or account.get("accountNumber")
        raw = pages(client, "get_equity_orders", {**arguments, "account_number": number}, "orders")

    distinct = {}
    for entry in raw:
        if kind == "crypto":
            entry = {**entry, "symbol": entry.get("currency_code")}
        normalized = normalize_order(entry, key, account_id)
        if symbol and (normalized["symbol"] != symbol or timestamp(normalized["updatedAt"]) < cutoff):
            continue
        previous = distinct.get(normalized["id"])
        if previous is None or timestamp(normalized["updatedAt"]) > timestamp(previous["updatedAt"]):
            distinct[normalized["id"]] = normalized
    return list(distinct.values())


def read_activity(client, accounts, key):
    output = []
    for account in accounts:
        row = {**account_identity(account, key), "orders": None}
        try:
            row["orders"] = recent_orders(client, account, key, row["id"])
            row["updatedAt"] = now()
        except RobinhoodMCPAuthError:
            raise
        except Exception:
            # Keep the last good history for this account when a page fails.
            pass
        output.append(row)
    return output


if __name__ == "__main__":
    run(read_activity)
