"""Read Robinhood's realized P&L and paginated trade breakdown for a preset span."""

import sys

from read_activity import timestamp
from read_portfolio import RobinhoodMCPAuthError, account_identity, amount, now, pages, run


def normalize_trade(trade, index):
    date = timestamp(trade.get("timestamp"))
    gain = amount(trade.get("realized_gain"))
    if date is None or gain is None or not isinstance(trade.get("symbol"), str):
        raise ValueError("Invalid trade")
    return {
        "id": index,
        "timestamp": date.isoformat(),
        "symbol": trade["symbol"],
        "side": trade.get("side"),
        "quantity": amount(trade.get("quantity")),
        "price": amount(trade.get("price")),
        "gain": gain,
    }


def read_performance(client, accounts, key, span):
    output = []
    for account in accounts:
        row = {**account_identity(account, key), "performance": None}
        try:
            args = {"account_number": account["rhs_account_number"], "span": span}
            data = client.call_tool("get_realized_pnl", args)["data"]
            total = amount(data["total_returns"])
            if data["display_currency"] != "USD" or total is None:
                raise ValueError("Invalid realized P&L summary")
            try:
                raw = pages(client, "get_pnl_trade_history", args, "trades")
                trades = [normalize_trade(trade, index) for index, trade in enumerate(raw)]
            except RobinhoodMCPAuthError:
                raise
            except Exception:
                trades = None

            row["performance"] = {"realized": total, "trades": trades}
            row["updatedAt"] = now()
        except RobinhoodMCPAuthError:
            raise
        except Exception:
            pass
        output.append(row)
    return output


if __name__ == "__main__":
    span = sys.argv[1]
    run(lambda client, accounts, key: read_performance(client, accounts, key, span))
